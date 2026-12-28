import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

// The Rachana UiMiniPopup learns its anchor only from a click on its trigger. A confirmation that the code opens itself (bind:open set to true from a menu item or a swipe)
// has a hidden span as its trigger that nobody clicks, so without anchorElement the popup never shows. "Clear queue" in the Downloads order sheet did nothing because of this.
test("every confirmation popup with a hidden trigger span gets its span as anchorElement", () => {
  const missing: string[] = [];
  for (const name of readdirSync("src").filter(file => file.endsWith(".svelte"))) {
    const source = readFileSync(`src/${name}`, "utf8");
    for (const match of source.matchAll(/<UiMiniPopup\b([^\n]*?)>\s*\{#snippet trigger\(props\)\}<span \{\.\.\.props\}([^>]*)aria-hidden="true"/g)) {
      if (!/\banchorElement=/.test(match[1]!) || !/\bbind:this=/.test(match[2]!)) missing.push(`${name}: ${match[2]!.trim()}`);
    }
  }
  expect(missing).toEqual([]);
});
