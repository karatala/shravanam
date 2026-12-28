import { expect, test } from "bun:test";
import { appPageOf, defaultTabs, readTabPreferences, splitPages } from "../src/app-pages";
const stored = (value: string) => ({ getItem: () => value });

test("default tabs show Library, Player, Search, Authors and Playlists, other pages go to the menu", () => {
  expect(readTabPreferences(null)).toEqual(defaultTabs);
  expect(splitPages(defaultTabs, () => true)).toEqual({ tabs: ["library", "player", "search", "authors", "playlists"], menu: ["history", "downloads", "trash", "settings"] });
  expect(splitPages(defaultTabs, page => page !== "downloads").menu).toEqual(["history", "trash", "settings"]);
});
test("damaged tab preferences fall back to defaults and new pages join the end of a saved order", () => {
  expect(readTabPreferences(stored("!"))).toEqual(defaultTabs);
  expect(readTabPreferences(stored('{"order":["player","player"],"visible":[]}'))).toEqual(defaultTabs);
  const saved = readTabPreferences(stored('{"order":["settings","player"],"visible":["settings"]}'));
  expect(saved.order.slice(0, 2)).toEqual(["settings", "player"]);
  expect(saved.order).toHaveLength(defaultTabs.order.length);
  expect(splitPages(saved, () => true).tabs).toEqual(["settings", "search"]);
  // A page added later (Search) joins the tabs of an older saved choice when it is a default tab.
  const older = readTabPreferences(stored('{"order":["library","player","authors","playlists","history","downloads","trash","settings"],"visible":["library","player"]}'));
  expect(splitPages(older, () => true).tabs).toEqual(["library", "player", "search"]);
});
test("panel and library view map to one page, Editor has none", () => {
  expect(appPageOf("saved", "materials")).toBe("library");
  expect(appPageOf("saved", "recent")).toBe("history");
  expect(appPageOf("saved", "authors")).toBe("authors");
  expect(appPageOf("player", "trash")).toBe("player");
  expect(appPageOf("search", "materials")).toBe("search");
  expect(appPageOf("editor", "materials")).toBeUndefined();
});
