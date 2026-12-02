<script lang="ts">
  import UiTextArea from "@karatala/ui-rachana/UiTextArea.svelte";
  import { Capacitor } from "@capacitor/core";
  import Editor from "@karatala/ui-komandir/TextEditor.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import { markdownEdit, type MarkdownAction } from "./markdown-edit";
  import { onDestroy } from "svelte";
  import { dismissNoticeOwner, noticeOwner, notifyError } from "./notices";
  let { value = $bindable(""), label, language = "plaintext", readOnly = false, disabled = false, rows = 4, fill = false, maxLength, placeholder = "", class: className = "", oninput, onfocus, onformat }: { value?: string; label: string; language?: string; readOnly?: boolean; disabled?: boolean; rows?: number; fill?: boolean; maxLength?: number; placeholder?: string; class?: string; oninput?: (value: string) => void; onfocus?: () => void; onformat?: () => void } = $props();
  const russian = document.documentElement.lang === "ru";
  const loadEngine = () => import("./text-editor-runtime").then(module => module.engine);
  let editor: ReturnType<typeof Editor> | undefined = $state();
  let retrySequence = $state(0);
  const failureOwner = noticeOwner();
  onDestroy(() => dismissNoticeOwner(failureOwner));
  const nativeSelection = Capacitor.isNativePlatform() || matchMedia("(pointer: coarse), (max-width: 540px)").matches;
  let input = $state<HTMLTextAreaElement>();
  export function focus() { if (nativeSelection) input?.focus(); else editor?.focus(); }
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
  {#if language === "markdown"}<div class="format-tools" class:inactive={readOnly} inert={readOnly} aria-hidden={readOnly}><UiSegmentedGroup label={russian ? "Форматирование текста" : "Text formatting"}>{#each tools as tool}<UiButton label={russian ? tool.russian : tool.english} variant="icon" path={tool.path} disabled={disabled || readOnly} onclick={() => format(tool.action)} />{/each}</UiSegmentedGroup></div>{/if}
  <div class="editor-surface">{#if nativeSelection}<UiTextArea bind:input bind:value {rows} {placeholder} {disabled} readonly={readOnly} maxlength={maxLength} aria-label={label} onfocus={onfocus} oninput={event => oninput?.(event.currentTarget.value)} />{:else}{#key retrySequence}<Editor bind:this={editor} bind:value {label} {language} {readOnly} {disabled} {rows} {fill} {maxLength} {placeholder} {loadEngine} theme="shravanam-text" {oninput} {onfocus} onerror={failed} />{/key}{/if}</div>
</div>

<style>
  .text-editor { display: flex; flex-direction: column; gap: 4px; min-width: 0; --theme-editor-background: var(--ui-surface); }
  .text-editor.fill { height: var(--ui-text-editor-height, 100%); min-height: 0; }
  .format-tools { display: flex; flex: 0 0 auto; min-width: 0; }
  .format-tools.inactive { visibility: hidden; pointer-events: none; }
  .editor-surface { min-width: 0; min-height: 0; }
  .editor-surface :global(textarea) { resize: none; user-select: text; -webkit-user-select: text; font-size: max(16px, 1em); }
  .fill .editor-surface :global(textarea) { height: 100%; }
  .fill .editor-surface { flex: 1 1 auto; --ui-text-editor-height: 100%; }
</style>
