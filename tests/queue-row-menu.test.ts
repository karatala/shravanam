import { expect, test } from "bun:test";
import { queueRowActions } from "../src/queue-row-menu";

const labels = (actions: ReturnType<typeof queueRowActions>) => actions.map(action => "label" in action ? action.label : "");

test("a queue row menu shows only the actions that can run now", () => {
  const run = () => {};
  expect(labels(queueRowActions({ play: run, up: run, down: run, remove: run }, true))).toEqual(["Играть", "Выше", "Ниже", "Убрать из очереди"]);
  expect(labels(queueRowActions({ down: run, remove: run }, false))).toEqual(["Move down", "Remove from queue"]);
  expect(queueRowActions({}, true)).toEqual([]);
});