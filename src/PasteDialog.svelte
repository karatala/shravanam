<script lang="ts">
  import { tick } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiTextArea from "@karatala/ui-rachana/UiTextArea.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import UiSegmentedControl from "@karatala/ui-rachana/UiSegmentedControl.svelte";
  import { choosePasteKind, closePaste, pasteRequest, submitPaste } from "./paste-dialog";

  // The one paste window of the application (paste-dialog.ts). Player mounts it once; it opens in the upper middle of the window.
  let { russian = false }: { russian?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const pair = (value: [string, string]) => russian ? value[1] : value[0];
  const localized = (message: string) => message.includes(" / ") ? message.split(" / ")[russian ? 1 : 0] : message;
  let anchor = $state<HTMLElement>();
  let field = $state<HTMLInputElement | HTMLTextAreaElement>();
  let value = $state("");
  let shown = $state<typeof $pasteRequest>(null);
  let anchorPoint = $state({ x: 0, y: 0 });
  let open = $state(false);
  // The apply of the shown window: a new request puts its own text in the field, a refused try keeps the typed text.
  let lastApply: unknown;
  $effect(() => {
    const request = $pasteRequest;
    if (request && request.apply !== lastApply) {
      value = request.value;
      anchorPoint = { x: innerWidth / 2, y: Math.min(innerHeight / 4, 160) };
      void tick().then(() => tick()).then(() => { field?.focus({ preventScroll: true }); field?.select(); });
    }
    lastApply = request?.apply;
    shown = request;
    open = !!request;
  });
</script>

<span class="paste-anchor" bind:this={anchor} aria-hidden="true"></span>
{#if anchor}
  <UiMiniPopup bind:open anchorElement={anchor} {anchorPoint} align="center" width={360} title={shown ? pair(shown.title) : ""} restoreFocus={false} pending={!!shown?.busy} onopenchange={next => { if (!next) closePaste(); }}>
    {#if shown}
      <form class="paste-form" onsubmit={event => { event.preventDefault(); void submitPaste(value); }}>
        {#if shown.multiline}<UiTextArea bind:input={field as HTMLTextAreaElement} bind:value rows={6} aria-label={pair(shown.title)} placeholder={pair(shown.placeholder)} maxlength={100000} />
        {:else}<UiTextInput bind:input={field as HTMLInputElement} bind:value aria-label={pair(shown.title)} placeholder={pair(shown.placeholder)} maxlength={2048} />{/if}
        {#if shown.kinds}{@const kinds = shown.kinds}
          <UiSegmentedControl hover="color" fillWidth showLabels label={text("Paste as", "Вставить как")} value={kinds.value} options={kinds.options.map(option => ({ value: option.value, label: pair(option.label) }))} onchange={choosePasteKind} />
          <p class="paste-hint">{text(`Lines with a time: ${kinds.count(value, kinds.value)}`, `Строк со временем: ${kinds.count(value, kinds.value)}`)}</p>
        {:else if !shown.error}<p class="paste-hint">{text("The app could not take the text from the clipboard by itself. Paste it here.", "Приложение не смогло само взять текст из буфера. Вставьте его сюда.")}</p>{/if}
        <div class="paste-actions"><UiButton size="medium" type="submit" tone="primary" label={pair(shown.title)} text={text("Paste", "Вставить")} path={iconPaths.paste} disabled={shown.busy || !value.trim()} /></div>
      </form>
      <!-- Mounted with the problem, after the popup is in place, so the notice finds its dialog and shows inside it. -->
      {#if shown.error}<ErrorNotice message={localized(shown.error)} />{/if}
    {/if}
  </UiMiniPopup>
{/if}

<style>
  .paste-anchor { position: fixed; inset: 0 auto auto 0; width: 0; height: 0; }
  .paste-form { display: grid; gap: var(--app-space-2); min-width: 0; }
  .paste-hint { margin: 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .paste-actions { display: flex; justify-content: flex-end; }
</style>
