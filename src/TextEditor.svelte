<script lang="ts">
  import UiTextArea from "@karatala/ui-rachana/UiTextArea.svelte";
  import { Capacitor } from "@capacitor/core";
  import Editor from "@karatala/ui-komandir/TextEditor.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import { markdownEdit, type MarkdownAction } from "./markdown-edit";
  import { onDestroy } from "svelte";
  import type { Snippet } from "svelte";
  import { dismissNoticeOwner, noticeOwner, notifyError } from "./notices";
  let { value = $bindable(""), label, language = "plaintext", readOnly = false, disabled = false, rows = 4, fill = false, maxLength, placeholder = "", class: className = "", caption, actions, oninput, onfocus, onformat }: { value?: string; label: string; language?: string; readOnly?: boolean; disabled?: boolean; rows?: number; fill?: boolean; maxLength?: number; placeholder?: string; class?: string; caption?: string; actions?: Snippet; oninput?: (value: string) => void; onfocus?: () => void; onformat?: () => void } = $props();
  const russian = document.documentElement.lang === "ru";
  const loadEngine = () => import("./text-editor-runtime").then(module => module.engine);
  let editor: ReturnType<typeof Editor> | undefined = $state();
  let retrySequence = $state(0);
  const failureOwner = noticeOwner();
  onDestroy(() => dismissNoticeOwner(failureOwner));
  const nativeSelection = Capacitor.isNativePlatform() || matchMedia("(pointer: coarse), (max-width: 540px)").matches;
  let input = $state<HTMLTextAreaElement>();
  let reader = $state<HTMLDivElement>();
  export function focus() {
    if (disabled) return;
    if (readOnly) reader?.focus();
    else if (nativeSelection) input?.focus();
    else editor?.focus();
  }
  const tools: { action: MarkdownAction; path: string; english: string; russian: string }[] = [
    { action: "bold", path: iconPaths.bold, english: "Bold", russian: "Жирный" }, { action: "italic", path: iconPaths.italic, english: "Italic", russian: "Курсив" },
    { action: "heading", path: iconPaths.heading, english: "Heading", russian: "Заголовок" }, { action: "list", path: iconPaths.list, english: "List", russian: "Список" },
    { action: "link", path: iconPaths.formatLink, english: "Link", russian: "Ссылка" }, { action: "code", path: iconPaths.inlineCode, english: "Code", russian: "Код" },
  ];
  function format(action: MarkdownAction) {
    onformat?.();
    try {
      if (!nativeSelection) { editor?.focus(); editor?.applyEdit((source, selection) => markdownEdit(source, selection, action)); return; }
      if (!input || readOnly || disabled) return;
      const selected = markdownEdit(value, { start: input.selectionStart, end: input.selectionEnd }, action);
      const next = value.slice(0, selected.start) + selected.text + value.slice(selected.end);
      if (maxLength !== undefined && next.length > maxLength) { failed(new RangeError("maxlength")); return; }
      input.value = value = next;
      input.focus();
      input.setSelectionRange(selected.selectionStart, selected.selectionEnd);
      oninput?.(value);
    } finally { onformat?.(); }
  }
  function failed(error: unknown) {
    console.error("Cannot start the text editor", error);
    dismissNoticeOwner(failureOwner);
    if (error instanceof RangeError && error.message === "maxlength") notifyError(russian ? `Максимум ${maxLength} знаков. Сократите текст.` : `Maximum ${maxLength} characters. Shorten the text.`, failureOwner, { label: russian ? "К тексту" : "Open text", run: focus });
    else notifyError(russian ? "Не удалось открыть редактор." : "Cannot open the editor.", failureOwner, { label: russian ? "Повторить" : "Retry", run: () => { retrySequence++; } });
  }
</script>

<div class={`text-editor ${className}`} class:fill>
  {#if language === "markdown" && !readOnly || caption || actions}
    <div class="format-tools">
      {#if caption}<span class="caption" title={caption}>{caption}</span>{/if}
      {#if language === "markdown" && !readOnly}
        <div class="leading-tools">
          <UiSegmentedGroup label={russian ? "Форматирование текста" : "Text formatting"}>
            {#each tools as tool}<UiButton label={russian ? tool.russian : tool.english} variant="icon" path={tool.path} size={actions ? 22 : undefined} {disabled} onclick={() => format(tool.action)} />{/each}
          </UiSegmentedGroup>
        </div>
      {/if}
      {#if actions}<div class="trailing-tools">{@render actions()}</div>{/if}
    </div>
  {/if}
  <div class="editor-surface">
    {#if readOnly}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (Allow keyboard users to scroll this read-only region.) -->
      <div bind:this={reader} class="reader" class:placeholder={!value} role="region" aria-label={label} tabindex={disabled ? -1 : 0} style:max-height={fill ? undefined : `calc(${rows * 1.5}em + 8px)`}>{value || placeholder}</div>
    {:else if nativeSelection}
      <UiTextArea bind:input bind:value {rows} {placeholder} {disabled} maxlength={maxLength} aria-label={label} {onfocus} oninput={event => oninput?.(event.currentTarget.value)} />
    {:else}
      {#key retrySequence}<Editor bind:this={editor} bind:value {label} {language} {disabled} {rows} {fill} {maxLength} {placeholder} {loadEngine} theme="shravanam-text" {oninput} {onfocus} onerror={failed} />{/key}
    {/if}
  </div>
</div>

<style>
  .text-editor { display: flex; flex-direction: column; gap: 4px; min-width: 0; --theme-editor-background: transparent; }
  .text-editor.fill { height: var(--ui-text-editor-height, 100%); min-height: 0; }
  .format-tools, .trailing-tools { display: flex; align-items: center; gap: 2px; min-width: 0; }
  .format-tools { flex: 0 0 auto; }
  .caption { flex: 0 1 auto; max-width: 32%; min-width: 4ch; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-inline-end: 4px; color: var(--ui-text-muted); }
  .leading-tools { display: flex; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .trailing-tools { flex-shrink: 0; margin-inline-start: auto; }
  .editor-surface { min-width: 0; min-height: 0; --ui-field-surface: transparent; }
  .reader, .editor-surface :global(.ui-text-area) { user-select: text; -webkit-user-select: text; scrollbar-width: thin; }
  .editor-surface :global(.ui-text-area) { resize: none; }
  .reader { box-sizing: border-box; overflow: auto; padding-block: 4px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .reader.placeholder { color: var(--ui-text-muted); }
  .fill .reader, .fill .editor-surface :global(.ui-text-area) { height: 100%; }
  .fill .editor-surface { flex: 1 1 auto; --ui-text-editor-height: 100%; }
</style>
