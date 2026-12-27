import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { chooseDetailsTab, detailsCountText, linkedParts, type DetailsOption } from "../src/details-tabs";

const options: DetailsOption[] = [
  { value: "description", empty: true }, { value: "chapters", count: 3, empty: false }, { value: "comments", count: 0, empty: true }, { value: "notes", count: 2, empty: false },
];

test("the last chosen tab opens, an empty one gives the first tab with content", () => {
  expect(chooseDetailsTab("notes", options)).toBe("notes");
  expect(chooseDetailsTab("comments", options)).toBe("chapters");
  expect(chooseDetailsTab("queue", options)).toBe("chapters");
  expect(chooseDetailsTab("comments", options.map(option => ({ ...option, empty: true })))).toBe("comments");
  expect(chooseDetailsTab("queue", [])).toBeUndefined();
});

test("a count shows nothing for zero and 99+ above 99", () => {
  expect(detailsCountText(0)).toBe("");
  expect(detailsCountText(undefined)).toBe("");
  expect(detailsCountText(7)).toBe("7");
  expect(detailsCountText(120)).toBe("99+");
});

test("a text gives links and times that seek, other numbers stay text", () => {
  expect(linkedParts("Intro 1:05 and https://example.com/a?b=1. Then 1:02:03")).toEqual([
    { kind: "text", text: "Intro " }, { kind: "time", text: "1:05", time: 65 }, { kind: "text", text: " and " },
    { kind: "link", text: "https://example.com/a?b=1", url: "https://example.com/a?b=1" }, { kind: "text", text: ". Then " }, { kind: "time", text: "1:02:03", time: 3723 },
  ]);
  expect(linkedParts("score 3:75 and 10:00", 300)).toEqual([{ kind: "text", text: "score 3:75 and 10:00" }]);
});

test("details tabs fill the row with equal segments: a named icon size does not fix the width of a fill-width segment", () => {
  const sizes = readFileSync(new URL("../vendor/shared/packages/ui/src/sizes.css", import.meta.url), "utf8");
  const iconWidth = sizes.split("\n").find(line => line.includes(":is(.ui-icon-button, .is-circle)") && line.includes("max-width"));
  expect(iconWidth).toContain(":not(.is-fill-width)");
  const tabs = readFileSync(new URL("../src/DetailsTabs.svelte", import.meta.url), "utf8");
  expect(tabs).toMatch(/<UiSegmentedButton[^>]*\bfillWidth\b/);
});
