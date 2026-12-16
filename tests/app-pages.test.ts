import { expect, test } from "bun:test";
import { appPageOf, defaultTabs, readTabPreferences, splitPages } from "../src/app-pages";
const stored = (value: string) => ({ getItem: () => value });

test("default tabs show Library, Player, Authors and Playlists, other pages go to the menu", () => {
  expect(readTabPreferences(null)).toEqual(defaultTabs);
  expect(splitPages(defaultTabs, () => true)).toEqual({ tabs: ["library", "player", "authors", "playlists"], menu: ["history", "downloads", "trash", "settings"] });
  expect(splitPages(defaultTabs, page => page !== "downloads").menu).toEqual(["history", "trash", "settings"]);
});
test("damaged tab preferences fall back to defaults and new pages join the end of a saved order", () => {
  expect(readTabPreferences(stored("!"))).toEqual(defaultTabs);
  expect(readTabPreferences(stored('{"order":["player","player"],"visible":[]}'))).toEqual(defaultTabs);
  const saved = readTabPreferences(stored('{"order":["settings","player"],"visible":["settings"]}'));
  expect(saved.order.slice(0, 2)).toEqual(["settings", "player"]);
  expect(saved.order).toHaveLength(defaultTabs.order.length);
  expect(splitPages(saved, () => true).tabs).toEqual(["settings"]);
});
test("panel and library view map to one page, Editor has none", () => {
  expect(appPageOf("saved", "materials")).toBe("library");
  expect(appPageOf("saved", "recent")).toBe("history");
  expect(appPageOf("saved", "authors")).toBe("authors");
  expect(appPageOf("player", "trash")).toBe("player");
  expect(appPageOf("editor", "materials")).toBeUndefined();
});
