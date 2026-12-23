// Keep the KoMandir public editor services available before theme/model creation.
import "monaco-editor/features/register.all";
import * as engine from "monaco-editor/editor";
import "monaco-editor/languages/definitions/javascript/register";
import "monaco-editor/languages/definitions/markdown/register";
import { jsonDefaults } from "monaco-editor/languages/features/json/register";
import { editorColor } from "./editor-colors";

globalThis.MonacoEnvironment ??= { getWorker: () => new Worker(new URL("editor-worker.js", document.baseURI), { type: "module" }) };
jsonDefaults.setModeConfiguration({ tokens: true });

/** Theme tokens can be var() or color-mix() expressions, so a hidden probe gives the final rgb() color that editorColor reads. */
function themeColor(probe: HTMLElement, token: string, fallback: string) {
  probe.style.color = `var(${token}, ${fallback})`;
  return editorColor(getComputedStyle(probe).color, fallback);
}

/** The editor uses the field background, as text inputs do, and the light or dark Monaco colors of the current theme. */
function defineEditorTheme() {
  const probe = document.body.appendChild(document.createElement("span"));
  probe.hidden = true;
  const color = (token: string, fallback: string) => themeColor(probe, token, fallback);
  const background = color("--karatala-color-field", "#000000");
  engine.editor.defineTheme("shravanam-text", {
    base: document.documentElement.dataset.uiTheme === "light" ? "vs" : "vs-dark", inherit: true, rules: [], colors: {
      "editor.background": background, "editorGutter.background": background, "editorOverviewRuler.background": background, "editorOverviewRuler.border": "#00000000", "scrollbar.shadow": "#00000000", "editor.foreground": color("--karatala-color-text", "#e6e1d8"),
      "editor.selectionBackground": color("--karatala-color-selection", "#342a40"), "editorCursor.foreground": color("--karatala-color-focus", "#c4abe8"),
      "editorLineNumber.foreground": color("--karatala-color-muted", "#aaa69d"), "editorWidget.background": color("--karatala-color-surface", "#242321"),
    },
  });
  probe.remove();
}
defineEditorTheme();
new MutationObserver(() => { defineEditorTheme(); engine.editor.setTheme("shravanam-text"); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-app-theme", "data-ui-theme"] });
export { engine };
