import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { bottomStackHeight } from "../src/bottom-stack";

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("the bottom stack", () => {
  test("with no strip the stack has no height", () => {
    expect(bottomStackHeight([], 800)).toBe(0);
  });
  test("one strip, and three strips: the stack reaches the top of the highest one", () => {
    expect(bottomStackHeight([{ top: 700, height: 100 }], 800)).toBe(100);
    expect(bottomStackHeight([{ top: 700, height: 100 }, { top: 632, height: 56 }, { top: 508, height: 56 }, { top: 570, height: 56 }], 800)).toBe(292);
  });
  test("a hidden strip or a strip under the window does not count", () => {
    expect(bottomStackHeight([{ top: 300, height: 0 }, { top: 820, height: 40 }, { top: 720, height: 80 }], 800)).toBe(80);
  });
  test("every bottom strip is in the stack, and every page ends with the space of the stack", () => {
    expect(source("MiniPlayer.svelte")).toContain('data-bottom-stack class="mini-player');
    expect(source("MiniPlayerCompact.svelte")).toContain('data-bottom-stack class="mini-player"');
    expect(source("WorkBanner.svelte")).toContain('data-bottom-stack={inline ? undefined : ""}');
    expect(source("SelectionBar.svelte")).toContain('data-bottom-stack role="toolbar"');
    const notice = source("AppNotice.svelte");
    expect(notice).toContain('data-bottom-stack role="status"');
    expect(notice).toContain('data-bottom-stack={ownerId || top ? undefined : ""}');
    const player = source("Player.svelte");
    expect(player).toContain('<div class="bottom-stack-space" aria-hidden="true"></div>');
    expect(player).toContain(".bottom-stack-space { height: calc(var(--app-bottom-stack, 0px) + var(--app-space-2)); transition: height var(--app-motion) var(--app-motion-ease); }");
    expect(player).toContain('<div class="bottom-stack-backdrop" aria-hidden="true"></div>');
    expect(player).toContain(".bottom-stack-backdrop { position: fixed; z-index: 22; inset-inline: 0; bottom: 0; height: var(--app-bottom-stack, 0px);");
    expect(source("main.ts")).toContain("watchBottomStack();");
  });
  test("an Undo notice without a cover has no empty placeholder", () => {
    const notice = source("AppNotice.svelte");
    expect(notice).toContain("{#if undoCover}<RecordingCover src={undoCover} video={undo.recording?.video} />{/if}");
    expect(notice).toContain(".app-undo.no-cover { grid-template-columns: minmax(0, 1fr); }");
  });
});
