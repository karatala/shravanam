import { expect, test } from "bun:test";
import { defaultPlayerButtons, fittingSide, moveButton, parsePlayerButtons, splitButtons } from "../src/player-buttons";

test("a broken value gives the default set and unknown names are skipped", () => {
  expect(parsePlayerButtons("broken")).toEqual(defaultPlayerButtons);
  expect(parsePlayerButtons({ title: ["queue"] })).toEqual(defaultPlayerButtons);
  // The earlier "mini" set of a stored value is ignored without a message.
  expect(parsePlayerButtons({ title: ["rocket", "queue"], side: ["speed"], mini: ["speed", "speed"] })).toEqual({ title: ["queue"], side: ["speed"] });
  expect(parsePlayerButtons({ title: ["queue"], side: ["speed"] })).toEqual({ title: ["queue"], side: ["speed"] });
});

test("a button is never twice in the Player and every place keeps its limit", () => {
  const parsed = parsePlayerButtons({ title: ["queue", "shuffle", "sleep", "note", "editor", "open", "bookmark"], side: ["queue", "speed", "repeat", "ab", "bookmark", "sleep"], mini: ["queue"] });
  // "editor" and "note" are stored names of the removed Editor and Note buttons: they are skipped as unknown.
  expect(parsed.title).toEqual(["queue", "shuffle", "sleep", "open", "bookmark"]);
  expect(parsed.side).toEqual(["speed", "repeat", "ab"]);
  expect("mini" in parsed).toBe(false);
});

test("side buttons split evenly and the edge buttons go to More first", () => {
  expect(splitButtons(["bookmark", "ab", "speed", "repeat"])).toEqual({ left: ["bookmark", "ab"], right: ["speed", "repeat"] });
  expect(fittingSide(["bookmark", "ab", "speed", "repeat"], 1)).toEqual({ left: ["ab"], right: ["speed"], hidden: ["bookmark", "repeat"] });
  expect(fittingSide(["bookmark", "ab", "speed", "repeat"], 0).hidden).toEqual(["bookmark", "ab", "speed", "repeat"]);
});

test("a button moves one step and stays at an end", () => {
  expect(moveButton(["shuffle", "queue"], "queue", -1)).toEqual(["queue", "shuffle"]);
  expect(moveButton(["shuffle", "queue"], "shuffle", -1)).toEqual(["shuffle", "queue"]);
});
