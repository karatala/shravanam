<script lang="ts">
  // The menu of every text field on a computer: Cut, Copy, Paste and Select all in the language of the interface, only the actions that can run now.
  // A finger keeps the text selection and the menu of the system. Without clipboard access (a page over plain HTTP) the menu of the browser stays, because it can still paste.
  import { onDestroy, tick } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiContextMenu from "@karatala/ui/UiContextMenu.svelte";
  import type { TextEditAction } from "@karatala/karatala-ts/dom-input";
  import { localization } from "./localization";
  import { notifyError } from "./notices";
  import { editorTextField, plainTextField, type TextMenuField } from "./text-menu";

  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const label = (action: TextEditAction) => ({ cut: text("Cut", "Вырезать"), copy: text("Copy", "Копировать"), paste: text("Paste", "Вставить"), "select-all": text("Select all", "Выбрать всё") })[action];
  let menu = $state.raw<{ field: TextMenuField; left: number; top: number } | null>(null);
  /** The field that had the focus. While the menu is open it must not see the focus leave: a name field saves and closes on blur, and then there is nothing to paste into. */
  let held: Element | null = null;
  /** The menu gives the focus back after it is closed, when its state is empty already. */
  let returnFocus = () => {};

  function holdFocus(event: FocusEvent) { if (held && event.target === held) event.stopImmediatePropagation(); }
  function release() {
    const element = held;
    held = null;
    // The person went to another place instead of the field, so the field now gets the leave event that it did not see.
    if (!element?.isConnected || element === document.activeElement) return;
    const relatedTarget = document.activeElement;
    element.dispatchEvent(new FocusEvent("blur", { relatedTarget }));
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget }));
  }
  function show(field: TextMenuField, left: number, top: number) {
    if (!field.actions.length) return;
    held = document.activeElement;
    returnFocus = field.focus;
    menu = { field, left, top };
  }
  function open(event: MouseEvent) {
    const touch = event instanceof PointerEvent && event.pointerType === "touch";
    if (touch || event.defaultPrevented || !navigator.clipboard || !(event.target instanceof Element)) return;
    const editorElement = event.target.closest(".monaco-editor"), { clientX: left, clientY: top } = event;
    if (editorElement) {
      event.preventDefault(); event.stopPropagation();
      // The editor is on the page, so its code is loaded already.
      void import("./text-editor-runtime").then(({ engine }) => {
        const editor = engine.editor.getEditors().find(item => item.getDomNode() === editorElement);
        if (editor) show(editorTextField(editor, navigator.clipboard), left, top);
      });
      return;
    }
    const field = plainTextField(event.target);
    if (!field) return;
    event.preventDefault(); event.stopPropagation();
    show(field, left, top);
  }
  async function close() { menu = null; await tick(); setTimeout(release); }
  function run(action: TextEditAction) {
    const field = menu?.field;
    void close();
    field?.run(action).catch(error => {
      console.error("Cannot use the clipboard", error);
      notifyError(text("The clipboard is not available. Press Ctrl+C, Ctrl+X or Ctrl+V in the field.", "Буфер обмена недоступен. Нажмите Ctrl+C, Ctrl+X или Ctrl+V в поле."));
    });
  }
  onDestroy(() => { held = null; });
</script>

<svelte:window oncontextmenucapture={open} onblurcapture={holdFocus} onfocusoutcapture={holdFocus} />
{#if menu}
  {#key menu}
    <UiContextMenu label={text("Edit text", "Правка текста")} left={menu.left} top={menu.top} onClose={close} onFocusReturn={() => returnFocus()}>
      {#each menu.field.actions as action (action)}
        <UiButton role="menuitem" onclick={() => run(action)}><span class="ui-menu-caption">{label(action)}</span></UiButton>
      {/each}
    </UiContextMenu>
  {/key}
{/if}