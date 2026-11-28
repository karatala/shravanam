<script lang="ts">
  import Editor from "@karatala/ui-komandir/TextEditor.svelte";
  import { notifyError } from "./notices";
  let { value = $bindable(""), label, language = "plaintext", readOnly = false, disabled = false, rows = 4, fill = false, maxLength, placeholder = "", class: className = "", oninput, onfocus }: { value?: string; label: string; language?: string; readOnly?: boolean; disabled?: boolean; rows?: number; fill?: boolean; maxLength?: number; placeholder?: string; class?: string; oninput?: (value: string) => void; onfocus?: () => void } = $props();
  const russian = document.documentElement.lang === "ru";
  const loadEngine = () => import("./text-editor-runtime").then(module => module.engine);
  function failed(error: unknown) {
    console.error("Cannot start the text editor", error);
    if (error instanceof RangeError && error.message === "maxlength") notifyError(russian ? `Текст «${label}» не может превышать ${maxLength} символов. Сократите вставляемый фрагмент.` : `The text in “${label}” cannot exceed ${maxLength} characters. Paste a smaller section.`);
    else notifyError(russian ? "Не удалось открыть текстовый редактор. Перезагрузите страницу и повторите. Сохранённый текст останется в библиотеке." : "Cannot open the text editor. Reload the page and retry. Saved text stays in the library.");
  }
</script>

<Editor bind:value {label} {language} {readOnly} {disabled} {rows} {fill} {maxLength} {placeholder} class={className} {loadEngine} theme="shravanam-text" {oninput} {onfocus} onerror={failed} />
