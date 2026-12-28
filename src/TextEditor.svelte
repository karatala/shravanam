<script lang="ts">
  import { localization } from "./localization";
  import UiTextArea from "@karatala/ui-rachana/UiTextArea.svelte";
  import { Capacitor } from "@capacitor/core";
  import Editor from "@karatala/ui/UiTextEditor.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import { markdownEdit, type MarkdownAction } from "./markdown-edit";
  import { renderMarkdown } from "./markdown-reader";
  import { onDestroy } from "svelte";
  import type { Snippet } from "svelte";
  import { dismissNoticeOwner, noticeOwner, notifyError } from "./notices";
  let { value = $bindable(""), label, language = "plaintext", readOnly = false, disabled = false, rows = 4, fill = false, maxLength, placeholder = "", class: className = "", caption, actions, oninput, onfocus, onformat }: { value?: string; label: string; language?: string; readOnly?: boolean; disabled?: boolean; rows?: number; fill?: boolean; maxLength?: number; placeholder?: string; class?: string; caption?: string; actions?: Snippet; oninput?: (value: string) => void; onfocus?: () => void; onformat?: () => void } = $props();
  const russian = $derived($localization.language === "ru");
  const loadEngine = () => import("./text-editor-runtime").then(module => module.engine);
  let editor: ReturnType<typeof Editor> | undefined = $state();
  let retrySequence = $state(0);
  const failureOwner = noticeOwner();
  onDestroy(() => dismissNoticeOwner(failureOwner));
  const nativeSelection = Capacitor.isNativePlatform() || matchMedia("(pointer: coarse), (max-width: 540px)").matches;
  let input = $state<HTMLTextAreaElement>();
  let reader = $state<HTMLDivElement>();
  const rendered = $derived(readOnly && language === "markdown" && value ? renderMarkdown(value) : undefined);
  /** Selects the text from `from` to `to` and brings it into view, for "Go to the current time" of the subtitle source. It does not change the text. */
  export function reveal(from: number, to: number) {
    if (disabled || readOnly) return;
    if (!nativeSelection) { editor?.applyEdit(() => ({ start: from, end: from, text: "", selectionStart: from, selectionEnd: to })); editor?.focus(); return; }
    const control = input;
    if (!control) return;
    control.focus({ preventScroll: true });
    control.setSelectionRange(from, to);
    // A hidden copy with the same font and width measures how high the text before the cue is; a textarea has no other way to tell it.
    const mirror = document.createElement("div"), style = getComputedStyle(control);
    Object.assign(mirror.style, { position: "fixed", left: "-10000px", top: "0", visibility: "hidden", width: `${control.clientWidth}px`, font: style.font, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing, padding: style.padding, boxSizing: "border-box", whiteSpace: "pre-wrap", overflowWrap: style.overflowWrap, wordBreak: style.wordBreak, tabSize: style.tabSize });
    mirror.textContent = control.value.slice(0, from) + "\u200b";
    document.body.append(mirror);
    const height = mirror.scrollHeight;
    mirror.remove();
    control.scrollTop = Math.max(0, height - control.clientHeight / 3);
    if (control.scrollHeight <= control.clientHeight) control.scrollIntoView({ block: "nearest" });
  }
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
    { action: "highlight", path: iconPaths.highlightText, english: "Highlight", russian: "Выделить маркером" }, { action: "strike", path: iconPaths.strikethrough, english: "Strikethrough", russian: "Зачеркнуть" },
    { action: "case", path: iconPaths.letterCase, english: "Change case", russian: "Сменить регистр" },
  ];
  function format(action: MarkdownAction) {
    onformat?.();
    try {
      if (readOnly || disabled) return;
      if (!nativeSelection) { editor?.applyEdit((source, selection) => markdownEdit(source, selection, action)); return; }
      const control = input;
      if (!control) return;
      const source = control.value;
      const selected = markdownEdit(source, { start: control.selectionStart, end: control.selectionEnd }, action);
      if (source.slice(selected.start, selected.end) === selected.text) return;
      const length = source.length - (selected.end - selected.start) + selected.text.length;
      if (maxLength !== undefined && length > maxLength) { failed(new RangeError("maxlength")); return; }
      const { scrollTop, scrollLeft, selectionDirection } = control;
      control.setRangeText(selected.text, selected.start, selected.end);
      control.focus({ preventScroll: true });
      control.setSelectionRange(selected.selectionStart, selected.selectionEnd, selectionDirection);
      control.scrollTop = scrollTop;
      control.scrollLeft = scrollLeft;
      value = control.value;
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
        <!-- The formatting row is a toolbar, so its buttons follow the tool kind and do not rise. -->
        <div class="leading-tools ui-tool-grid">
          <UiSegmentedGroup label={russian ? "Форматирование текста" : "Text formatting"} hover="color">
            {#each tools as tool}<UiButton label={russian ? tool.russian : tool.english} variant="icon" path={tool.path} size={actions ? "small" : undefined} {disabled} onpointerdown={event => event.preventDefault()} onclick={() => format(tool.action)} />{/each}
          </UiSegmentedGroup>
        </div>
      {/if}
      {#if actions}<div class="trailing-tools">{@render actions()}</div>{/if}
    </div>
  {/if}
  <div class="editor-surface">
    {#if readOnly}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (Allow keyboard users to scroll this read-only region.) -->
      <div bind:this={reader} class="reader" class:markdown-reader={rendered !== undefined} class:placeholder={!value} role="region" aria-label={label} tabindex={disabled ? -1 : 0} style:max-height={fill ? undefined : `var(--reader-max-height, calc(${rows * 1.5}em + 8px))`}>{#if rendered !== undefined}{@html rendered}{:else}{value || placeholder}{/if}</div>
    {:else if nativeSelection}
      <UiTextArea bind:input bind:value {rows} {placeholder} {disabled} maxlength={maxLength} aria-label={label} {onfocus} oninput={event => oninput?.(event.currentTarget.value)} />
    {:else}
      {#key retrySequence}<Editor bind:this={editor} bind:value {label} {language} {disabled} {rows} {fill} {maxLength} {placeholder} {loadEngine} theme="shravanam-text" {oninput} {onfocus} onerror={failed} />{/key}
    {/if}
  </div>
</div>

<style>
  .text-editor { display: flex; flex-direction: column; gap: var(--app-space-1); min-width: 0; --theme-editor-background: transparent; }
  .text-editor.fill { height: var(--ui-text-editor-height, 100%); min-height: 0; }
  .format-tools, .trailing-tools { display: flex; align-items: center; gap: var(--app-space-half); min-width: 0; }
  .format-tools { flex: 0 0 auto; }
  .caption { flex: 0 1 auto; max-width: 32%; min-width: 4ch; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-inline-end: var(--app-space-1); color: var(--karatala-color-muted); }
  .leading-tools { display: flex; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .trailing-tools { flex-shrink: 0; margin-inline-start: auto; }
  .editor-surface { min-width: 0; min-height: 0; --karatala-color-field: transparent; }
  .reader, .editor-surface :global(.ui-text-area) { user-select: text; -webkit-user-select: text; scrollbar-width: thin; }
  .editor-surface :global(.ui-text-area) { resize: none; }
  .reader { box-sizing: border-box; overflow: auto; padding-block: var(--app-space-1); line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .markdown-reader { white-space: normal; }
  .markdown-reader :global(:first-child) { margin-block-start: 0; }
  .markdown-reader :global(:last-child) { margin-block-end: 0; }
  .markdown-reader :global(p), .markdown-reader :global(pre), .markdown-reader :global(blockquote), .markdown-reader :global(ul), .markdown-reader :global(ol) { margin-block: 0 .65em; }
  .markdown-reader :global(blockquote) { margin-inline: 0; padding-inline: .75em; color: var(--karatala-color-muted); }
  .markdown-reader :global(pre) { white-space: pre-wrap; }
  .markdown-reader :global(code) { font-family: monospace; background: var(--karatala-color-surface); }
  .markdown-reader :global(a) { color: var(--karatala-color-focus); }
  .markdown-reader :global(mark) { color: var(--app-highlight-text); background: var(--app-highlight-surface); }
  .reader.placeholder { color: var(--karatala-color-muted); }
  .fill .reader, .fill .editor-surface :global(.ui-text-area) { height: 100%; }
  .fill .editor-surface { flex: 1 1 auto; --ui-text-editor-height: 100%; }
</style>
