import { runTextEdit, textEditActions, textEditTarget, type TextEditAction } from "@karatala/karatala-ts/dom-input";
import type { engine } from "./text-editor-runtime";

/** What the text menu needs from a field. The actions that can run now are listed; the others are not shown. */
export type TextMenuField = { actions: TextEditAction[]; run: (action: TextEditAction) => Promise<void>; focus: () => void };
type MonacoEditor = ReturnType<typeof engine.editor.getEditors>[number];

const order: TextEditAction[] = ["cut", "copy", "paste", "select-all"];
const isEmpty = (element: Element) => element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? !element.value : !element.textContent;

/** An ordinary input, text area or contenteditable field. */
export function plainTextField(eventTarget: EventTarget | null): TextMenuField | null {
  const target = textEditTarget(eventTarget);
  if (!target) return null;
  const available = textEditActions(target);
  return {
    actions: order.filter(action => available[action] && (action !== "select-all" || !isEmpty(target.element))),
    run: action => runTextEdit(target, action),
    focus: () => { if (target.element.isConnected) target.element.focus({ preventScroll: true }); },
  };
}

/** The document editor (Monaco) draws its text itself, so its actions go through its own commands and keep its Undo history. */
export function editorTextField(editor: MonacoEditor, clipboard: Pick<Clipboard, "readText" | "writeText">): TextMenuField {
  const model = editor.getModel(), selection = editor.getSelection();
  const selected = model && selection ? model.getValueInRange(selection) : "";
  const writable = !editor.getRawOptions().readOnly;
  const replace = (text: string) => {
    if (!selection || editor.getModel() !== model) return;
    editor.pushUndoStop();
    editor.executeEdits("text-menu", [{ range: selection, text, forceMoveMarkers: true }]);
    editor.pushUndoStop();
    const end = editor.getSelection()?.getEndPosition();
    if (end) editor.setPosition(end);
  };
  return {
    actions: order.filter(action => action === "copy" ? selected : action === "cut" ? selected && writable : action === "paste" ? writable : model?.getValueLength()),
    async run(action) {
      editor.focus();
      if (action === "select-all") { if (model) editor.setSelection(model.getFullModelRange()); return; }
      if (action === "paste") { replace(await clipboard.readText()); return; }
      await clipboard.writeText(selected);
      if (action === "cut") replace("");
    },
    focus: () => editor.focus(),
  };
}