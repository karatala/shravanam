import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parse } from "svelte/compiler";

const failureName = /^(?:error|failure|warnings?)(?:[A-Z_]|$)|(?:Error|Failure|Warnings?)$/;
const failureText = /\b(?:Cannot|Could not|Failed to|Unable to)\b|Не удалось|Ошибка(?:\s|:)/;
function failureExpression(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const node = value as Record<string, unknown>;
  if (node.type === "ConditionalExpression") return failureExpression(node.consequent) || failureExpression(node.alternate);
  if (node.type === "Identifier" && failureName.test(String(node.name))) return true;
  if (node.type === "Literal" && typeof node.value === "string" && failureText.test(node.value)) return true;
  return Object.entries(node).some(([key, child]) => key !== "loc" && key !== "parent" && (Array.isArray(child) ? child.some(failureExpression) : failureExpression(child)));
}
function violations(source: string): string[] {
  const result: string[] = [];
  const ast = parse(source);
  function visit(value: unknown) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    const node = value as Record<string, any>;
    const line = source.slice(0, node.start ?? 0).split("\n").length;
    if (node.type === "Element") {
      for (const attribute of node.attributes ?? []) {
        const text = Array.isArray(attribute.value) ? attribute.value.map((part: any) => part.type === "Text" ? part.data : "").join(" ") : "";
        if (attribute.name === "role" && text === "alert" || attribute.name === "class" && /(?:^|\s)(?:error|warning|save-error|is-error|is-warning|ui-notice|ui-toast|app-notice)(?:\s|$)/.test(text) || attribute.type === "Class" && /^(?:error|warning)$/.test(attribute.name)) result.push(`${line}: use ErrorNotice, not an inline error container`);
      }
    }
    if (node.type === "MustacheTag" && failureExpression(node.expression) || node.type === "Text" && failureText.test(node.data ?? "")) result.push(`${line}: send failure text through ErrorNotice`);
    if (node.type === "InlineComponent" && node.name !== "ErrorNotice") {
      for (const attribute of node.attributes ?? []) if (["text", "message"].includes(attribute.name) && failureExpression(attribute.value)) result.push(`${line}: failure text belongs to ErrorNotice`);
    }
    for (const key of ["children", "else", "pending", "then", "catch"]) visit(node[key]);
  }
  visit(ast.html);
  if (/\.[\w-]*(?:status|feedback|message)\b[^{}]*\{[^{}]*overflow(?:-y)?\s*:\s*(?:auto|scroll)\b/i.test(ast.css?.content.styles ?? "")) result.push("status feedback must not create a scrolling area");
  return result;
}

test("notice boundary detects inline alerts, printed failures and scrolling feedback", () => {
  expect(violations('<p role="alert">Broken</p>')).not.toHaveLength(0);
  expect(violations('<p class="warning">Broken</p>')).not.toHaveLength(0);
  expect(violations('<div class="ui-toast">Broken</div>')).not.toHaveLength(0);
  expect(violations('<p class:error={failed}>Broken</p>')).not.toHaveLength(0);
  expect(violations('{#if failure}<p>{failure}</p>{/if}')).not.toHaveLength(0);
  expect(violations('<span>{errorText}</span>')).not.toHaveLength(0);
  expect(violations('<p>{text("Cannot save", "Не удалось сохранить")}</p>')).not.toHaveLength(0);
  expect(violations('<UiButton text={saveError} />')).not.toHaveLength(0);
  expect(violations('<p class="status">Working</p><style>.status{overflow:auto}</style>')).not.toHaveLength(0);
  expect(violations('<ErrorNotice message={failure} /><p class="status" role="status">{progress}%</p>')).toEqual([]);
  expect(violations('<p role="status">{error ? "Unavailable" : "Connected"}</p>')).toEqual([]);
});

test("all feature views send errors to the shared floating notification presenter", async () => {
  const directory = resolve(import.meta.dir, "../src");
  const failures: string[] = [];
  for await (const name of new Bun.Glob("**/*.svelte").scan({ cwd: directory, onlyFiles: true })) {
    if (name === "AppNotice.svelte") continue;
    for (const violation of violations(await readFile(resolve(directory, name), "utf8"))) failures.push(`${name}:${violation}`);
  }
  expect(failures).toEqual([]);
});
