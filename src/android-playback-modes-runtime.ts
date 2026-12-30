import { defaultNotificationButtons, validNotificationButtons } from "./notification-buttons";
import { defaultPreloadNext, exactAbLoop, insertIntoOrder, moveInOrder, nextAbLoop, nextRepeatMode, pickFromOrder, queueSequence, shouldPreloadNext, shuffledOrder, validQueueOrder, validRepeatMode } from "./playback-modes";
import { defaultVolumeKeys, validVolumeKeys } from "./volume-keys";

// Only this bundled entry point runs in the playback service interpreter.
function run(request: any): unknown {
  switch (request.type) {
    case "repeat": return validRepeatMode(request.value) ? request.value : null;
    case "next-repeat": return nextRepeatMode(request.value, true);
    case "ab-loop": return nextAbLoop(request.loop, request.time, request.duration);
    case "ab-loop-set": return exactAbLoop(request.start, request.end, request.duration);
    case "shuffle": return shuffledOrder(request.length, request.idx);
    case "order": return validQueueOrder(request.order, request.length) ? request.order : null;
    case "sequence": return queueSequence(request.length, request.idx, request.order ?? undefined, request.repeat, request.direction);
    case "insert": return insertIntoOrder(request.order, request.idx, request.insertion, request.count);
    case "move": return moveInOrder(request.order, request.from, request.to);
    case "pick": return pickFromOrder(request.order, request.idx, request.chosen);
    case "buttons": return validNotificationButtons(request.value) ? request.value : null;
    case "default-buttons": return defaultNotificationButtons;
    case "volume-keys": return validVolumeKeys(request.value) ? request.value : null;
    case "default-volume-keys": return defaultVolumeKeys;
    case "default-preload": return defaultPreloadNext;
    case "preload": return shouldPreloadNext(request.remaining);
  }
  throw new Error("Unknown playback mode request");
}
(globalThis as any).shravanamPlaybackModes = (input: string) => JSON.stringify({ value: run(JSON.parse(input)) });
