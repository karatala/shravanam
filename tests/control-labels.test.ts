import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parse } from "svelte/compiler";

const composite = /^Ui(?:NumberStepper|ZoomSelect|Select|WheelButton|PositionSlider|Button|CheckboxButton|Switch|MiniPopup)$|^Segmented(?:Control|Filter)$/;
function implicitActions(source: string) {
  const found: number[] = [];
  function visit(value: unknown, labelled = false) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(child => visit(child, labelled)); return; }
    const node = value as Record<string, any>;
    if (labelled && (node.type === "InlineComponent" && composite.test(node.name) || node.type === "Element" && node.name === "button")) found.push(source.slice(0, node.start).split("\n").length);
    const inside = labelled || node.type === "Element" && node.name === "label";
    for (const key of ["children", "else", "then", "catch", "pending"]) visit(node[key], inside);
  }
  visit(parse(source).html);
  return found;
}
test("captions cannot implicitly press the first button of a composite control", () => {
  expect(implicitActions('<label>Scale<UiZoomSelect /></label>')).toHaveLength(1);
  expect(implicitActions('<label>Every{#if true}<UiNumberStepper />{/if}</label>')).toHaveLength(1);
  expect(implicitActions('<label>Text<UiTextInput /></label>')).toHaveLength(0);
  expect(implicitActions('<div><span>Scale</span><UiZoomSelect label="Scale" /></div>')).toHaveLength(0);
});
test("application captions keep composite actions on their explicit controls", async () => {
  const issues: string[] = [];
  for await (const filename of new Bun.Glob("**/*.svelte").scan({ cwd: resolve("src") })) {
    const source = await readFile(resolve("src", filename), "utf8");
    for (const line of implicitActions(source)) issues.push(`${filename}:${line}`);
  }
  expect(issues).toEqual([]);
});
