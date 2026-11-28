// Keep the KoMandir public editor services available before theme/model creation.
import "monaco-editor/features/register.all";
import * as engine from "monaco-editor/editor";
import "monaco-editor/languages/definitions/javascript/register";
import "monaco-editor/languages/definitions/markdown/register";
import { jsonDefaults } from "monaco-editor/languages/features/json/register";
import { editorColor } from "./editor-colors";

globalThis.MonacoEnvironment ??= { getWorker: () => new Worker(new URL("editor-worker.js", document.baseURI), { type: "module" }) };
jsonDefaults.setModeConfiguration({ tokens: true });
const style = getComputedStyle(document.documentElement);
const color = (token: string, fallback: string) => editorColor(style.getPropertyValue(token), fallback);
const background = color("--ui-surface", "#000000");
engine.editor.defineTheme("shravanam-text", {
  base: "vs-dark", inherit: true, rules: [], colors: {
    "editor.background": background, "editorGutter.background": background, "editorOverviewRuler.background": background, "editorOverviewRuler.border": "#00000000", "scrollbar.shadow": "#00000000", "editor.foreground": color("--ui-text", "#e6e1d8"),
    "editor.selectionBackground": color("--ui-selected-surface", "#342a40"), "editorCursor.foreground": color("--ui-accent", "#c4abe8"),
    "editorLineNumber.foreground": color("--ui-text-muted", "#aaa69d"), "editorWidget.background": color("--ui-subtle-surface", "#242321"),
  },
});
export { engine };
