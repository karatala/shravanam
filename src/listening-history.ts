import type { Values } from "./data/model";

type Sample = { mediaId: string; position: number; playing: boolean; now: number };

// A paused restore or a seek alone is not evidence that the interval was heard.
export function createListeningHistory(deviceId: string) {
  let previous: Sample | null = null;
  let span: Values["history"] | null = null;
  let id = "";
  let sequence = 0;
  return {
    reset() { previous = null; span = null; },
    sample(current: Sample | null) {
      const last = previous;
      previous = current?.playing ? current : null;
      if (!current || !last || last.mediaId !== current.mediaId || current.now < last.now) { span = null; return null; }
      const elapsed = (current.now - last.now) / 1000;
      const delta = current.position - last.position;
      if (delta < 0 || delta > elapsed * 4 + 1) { span = null; return null; }
      if (delta === 0) { if (!current.playing) span = null; return null; }
      if (!span) {
        id = `h-${deviceId}-${last.now.toString(36)}-${(++sequence).toString(36)}`;
        span = { mediaId: current.mediaId, startedAt: last.now, endedAt: current.now, from: last.position, to: current.position };
      } else { span = { ...span, endedAt: current.now, to: current.position }; }
      const record = { id, value: span };
      if (!current.playing) span = null;
      return record;
    }
  };
}
