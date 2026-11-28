import { expect, test } from "bun:test";
import { editorColor } from "../src/editor-colors";

test("Monaco theme colors expand short CSS hex and retain complete hex", () => {
  expect(editorColor("#000")).toBe("#000000");
  expect(editorColor(" #AbC ")).toBe("#aabbcc");
  expect(editorColor("#abc8")).toBe("#aabbcc88");
  expect(editorColor("#123456")).toBe("#123456");
  expect(editorColor("#12345678")).toBe("#12345678");
  expect(editorColor("black")).toBe("#000000");
  expect(editorColor("transparent")).toBe("#00000000");
});

test("computed RGB and alpha forms become complete Monaco hex colors", () => {
  expect(editorColor("rgb(12, 34, 56)")).toBe("#0c2238");
  expect(editorColor("rgba(255, 0, 128, 0.5)")).toBe("#ff008080");
  expect(editorColor("rgb(100% 0% 50% / 25%)")).toBe("#ff008040");
  expect(editorColor("rgb(12 34 56)")).toBe("#0c2238");
  expect(editorColor("rgb(300 -5 12)")).toBe("#ff000c");
});

test("unsupported or malformed CSS never reaches the editor theme", () => {
  for (const value of ["", "#00", "#12345", "color-mix(in srgb, black, white)", "var(--ui-text)", "rgb(12 34)", "rgb(nan 0 1)", "rgba(0,0,0,/bad)", "rgb(0 0 0 / .5 / .2)"]) expect(editorColor(value, "#c4abe8")).toBe("#c4abe8");
  expect(editorColor("unknown", "also invalid")).toBe("#000000");
});
