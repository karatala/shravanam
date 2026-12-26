import { expect, test } from "bun:test";
import { validPlaybackCommand } from "../src/playback";
import { exactAbLoop, insertIntoOrder, moveInOrder, nextAbLoop, nextRepeatMode, pickFromOrder, queueSequence, reachedAbEnd, shuffledOrder, validQueueOrder } from "../src/playback-modes";
import { editPlaybackQueue, enqueuePlayback, pickQueued, removeQueued, savedPlaybackQueue, withQueueOrder } from "../src/playback-queue";
import { defaultNotificationButtons, setNotificationButton, validNotificationButtons } from "../src/notification-buttons";

test("repeat steps through its modes and skips the queue mode without a queue", () => {
  expect(nextRepeatMode("off", true)).toBe("queue");
  expect(nextRepeatMode("queue", true)).toBe("one");
  expect(nextRepeatMode("one", true)).toBe("off");
  expect(nextRepeatMode("off", false)).toBe("one");
  expect(nextRepeatMode("queue", false)).toBe("off");
});

test("the A-B button sets A, then B, then clears", () => {
  const start = nextAbLoop(null, 10, 100);
  expect(start).toEqual({ start: 10 });
  expect(nextAbLoop(start, 10.2, 100)).toEqual({ start: 10 });
  expect(nextAbLoop(start, 25, 100)).toEqual({ start: 10, end: 25 });
  expect(nextAbLoop(start, 4, 100)).toEqual({ start: 4, end: 10 });
  expect(nextAbLoop(start, 100, 100)).toEqual({ start: 10, end: 99.75 });
  expect(nextAbLoop({ start: 10, end: 25 }, 12, 100)).toBeNull();
});

test("the loop jumps only when playback itself reaches B", () => {
  const loop = { start: 10, end: 25 };
  expect(reachedAbEnd(loop, 24.9, 25.01)).toBe(true);
  expect(reachedAbEnd(loop, 40, 41)).toBe(false);
  expect(reachedAbEnd({ start: 10 }, 24.9, 25.01)).toBe(false);
  expect(reachedAbEnd(null, 24.9, 25.01)).toBe(false);
});

test("the queue sequence follows repeat, shuffle and direction", () => {
  expect(queueSequence(4, 1, undefined, "off")).toEqual([2, 3]);
  expect(queueSequence(4, 1, undefined, "queue")).toEqual([2, 3, 0, 1]);
  expect(queueSequence(4, 1, undefined, "off", -1)).toEqual([0]);
  expect(queueSequence(4, 1, undefined, "queue", -1)).toEqual([0, 3, 2, 1]);
  expect(queueSequence(3, -1, undefined, "off")).toEqual([0, 1, 2]);
  expect(queueSequence(3, -1, undefined, "queue")).toEqual([0, 1, 2]);
  expect(queueSequence(4, 2, [0, 2, 3, 1], "off")).toEqual([3, 1]);
  expect(queueSequence(4, 2, [0, 2, 3, 1], "queue")).toEqual([3, 1, 0, 2]);
  expect(queueSequence(1, 0, undefined, "queue")).toEqual([0]);
});

test("shuffle plays every entry once and starts from the current one", () => {
  for (let attempt = 0; attempt < 20; attempt++) {
    const order = shuffledOrder(12, 5);
    expect(order[0]).toBe(5);
    expect(validQueueOrder(order, 12)).toBe(true);
  }
  expect(validQueueOrder(shuffledOrder(3, -1), 3)).toBe(true);
  for (const order of [[0, 0, 1], [0, 1], [0, 1, 3], [0, 1, "2"], null]) expect(validQueueOrder(order, 3)).toBe(false);
});

test("queue changes keep a valid play order", () => {
  expect(insertIntoOrder([2, 0, 1], 0, 1, 2)).toEqual([4, 0, 1, 2, 3]);
  const appended = insertIntoOrder([1, 0, 2], 0, 3, 2, () => 0.99);
  expect(validQueueOrder(appended, 5)).toBe(true);
  expect(appended.slice(0, 2)).toEqual([1, 0]);
  expect(moveInOrder([2, 0, 3, 1], 1)).toEqual([1, 0, 2]);
  expect(moveInOrder([2, 0, 3, 1], 1, 3)).toEqual([1, 0, 2, 3]);
  expect(moveInOrder([2, 0, 3, 1], 3, 1)).toEqual([3, 0, 1, 2]);
  expect(pickFromOrder([0, 3, 1, 2], 0, 2)).toEqual([0, 2, 3, 1]);
  expect(pickFromOrder([0, 3, 1, 2], 0, 0)).toEqual([0, 3, 1, 2]);
});

test("shuffle never changes the saved queue and off returns its order", () => {
  const queue = { id: "pl-1", mediaIds: ["a", "b", "c", "d"], idx: 1 };
  const shuffled = withQueueOrder(queue, true)!;
  expect(shuffled.mediaIds).toEqual(queue.mediaIds);
  expect(shuffled.order![0]).toBe(1);
  expect(withQueueOrder(shuffled, true)).toBe(shuffled);
  expect(withQueueOrder(shuffled, false)).toEqual(queue);
  expect(savedPlaybackQueue(JSON.parse(JSON.stringify(shuffled)))).toEqual(shuffled);
  expect(savedPlaybackQueue({ ...queue, order: [0, 0, 1, 2] })).toEqual(queue);
  const added = enqueuePlayback(shuffled, ["e"], true).queue;
  expect(added.mediaIds).toEqual(["a", "b", "e", "c", "d"]);
  expect(added.order!.slice(0, 2)).toEqual([1, 2]);
  const removed = editPlaybackQueue(added, { queueId: "pl-1", index: 2, mediaId: "e" })!;
  expect(removed).toEqual(shuffled);
  const picked = pickQueued(shuffled, 3);
  expect(picked.idx).toBe(3);
  expect(picked.order!.slice(0, 2)).toEqual([1, 3]);
  const purged = removeQueued(shuffled, new Set(["a", "c"]))!;
  expect(purged).toMatchObject({ mediaIds: ["b", "d"], idx: 0, order: [0, 1] });
  expect(removeQueued(queue, new Set(queue.mediaIds))).toBeNull();
});

test("mode and notification commands accept only known values", () => {
  expect(validPlaybackCommand({ type: "repeat", value: "one" })).toBe(true);
  expect(validPlaybackCommand({ type: "repeat", value: "all" as never })).toBe(false);
  expect(validPlaybackCommand({ type: "shuffle", value: true })).toBe(true);
  expect(validPlaybackCommand({ type: "shuffle", value: 1 as never })).toBe(false);
  expect(validPlaybackCommand({ type: "ab-loop", id: "a" })).toBe(true);
  expect(validPlaybackCommand({ type: "notification-buttons", value: defaultNotificationButtons })).toBe(true);
  expect(validPlaybackCommand({ type: "notification-buttons", value: { ...defaultNotificationButtons, back: "bookmark" } })).toBe(false);
});

test("a notification action has one place", () => {
  expect(validNotificationButtons(defaultNotificationButtons)).toBe(true);
  for (const value of [null, {}, { ...defaultNotificationButtons, back: "rate" }, { ...defaultNotificationButtons, back: "none" }, { ...defaultNotificationButtons, extra: "none" }]) expect(validNotificationButtons(value)).toBe(false);
  expect(setNotificationButton(defaultNotificationButtons, "back", "bookmark")).toEqual({ backSecondary: "none", back: "bookmark", forward: "seek-forward", forwardSecondary: "seek-back" });
  expect(setNotificationButton(defaultNotificationButtons, "forwardSecondary", "none")).toEqual({ ...defaultNotificationButtons, forwardSecondary: "none" });
  // The place beside Play/Pause must not stay empty, so it gets the first free action.
  expect(setNotificationButton(defaultNotificationButtons, "backSecondary", "seek-back")).toEqual({ backSecondary: "seek-back", back: "previous", forward: "seek-forward", forwardSecondary: "bookmark" });
});

test("a saved A-B segment gives the same loop limits as the button", () => {
  expect(exactAbLoop(10, 20, 100)).toEqual({ start: 10, end: 20 });
  expect(exactAbLoop(20, 10, 100)).toEqual({ start: 10, end: 20 });
  expect(exactAbLoop(90, 120, 100)).toEqual({ start: 90, end: 99.75 });
  expect(exactAbLoop(10, 10.2, 100)).toBeNull();
  expect(exactAbLoop(Number.NaN, 10, 100)).toBeNull();
  expect(validPlaybackCommand({ type: "ab-loop-set", id: "f-1", start: 1, end: 2 })).toBe(true);
  expect(validPlaybackCommand({ type: "ab-loop-set", id: "f-1", start: 2, end: 1 })).toBe(false);
});
