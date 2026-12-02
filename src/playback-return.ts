type Sample = { id: string; time: number; now: number; paused: boolean; speed: number };

const storageKey = "shravanam-playback-returns";
const maxRecordings = 100;
const maxPoints = 3;
const empty: readonly number[] = [];
type ReturnStorage = Pick<Storage, "getItem" | "setItem">;

function validPoint(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function createPlaybackReturn(storage?: ReturnStorage) {
  let previous: Sample | undefined;
  let seconds = 0;
  let seeking = false;
  let beforePause: {sample: Sample; seconds: number} | undefined;
  const points = new Map<string, readonly number[]>();
  try {
    const raw = storage?.getItem(storageKey);
    if (raw && raw.length <= 64000) {
      const entries: unknown = JSON.parse(raw);
      if (Array.isArray(entries)) for (const entry of entries.slice(-maxRecordings)) {
        if (Array.isArray(entry) && typeof entry[0] === "string" && entry[0].length <= 128 && Array.isArray(entry[1])) {
          const values = entry[1].slice(0, maxPoints).filter(validPoint);
          if (values.length) points.set(entry[0], values);
        }
      }
    }
  } catch { /* The current session can still keep return points. */ }
  function recent(id: string) { return points.get(id) ?? empty; }
  function capture(sample: Sample, minimumMinutes: number) {
    const candidate = seconds >= minimumMinutes * 60 ? sample : beforePause && beforePause.seconds >= minimumMinutes * 60 ? beforePause.sample : undefined;
    beforePause = undefined;
    if (!candidate || !validPoint(candidate.time)) return;
    const values = [candidate.time, ...recent(candidate.id).filter(point => Math.abs(point - candidate.time) >= 1)].slice(0, maxPoints);
    points.delete(candidate.id);
    points.set(candidate.id, values);
    if (points.size > maxRecordings) points.delete(points.keys().next().value!);
    try { storage?.setItem(storageKey, JSON.stringify([...points])); } catch { /* Keep the points in memory. */ }
  }
  return {
    recent,
    sample(next: Sample | undefined, minimumMinutes: number) {
      if (!next || next.id !== previous?.id || seeking) { seconds = 0; beforePause = undefined; }
      else {
        const elapsed = Math.max(0, (next.now - previous.now) / 1000);
        const delta = next.time - previous.time;
        if (delta < -0.75 || Math.abs(delta - (previous.paused ? 0 : elapsed * previous.speed)) > Math.max(2, elapsed * 0.5)) {
          capture(previous, minimumMinutes);
          seconds = 0;
        } else if (!previous.paused && next.paused) {
          if (elapsed <= 5 && delta >= 0) seconds += Math.min(elapsed, delta / Math.max(0.25, previous.speed));
          if (seconds >= minimumMinutes * 60) beforePause = {sample:next,seconds};
          seconds = 0;
        } else if (previous.paused || elapsed > 5) seconds = 0;
        else if (delta > 0) seconds += elapsed;
      }
      seeking = false;
      previous = next;
      return next ? recent(next.id) : empty;
    },
    beforeSeek(minimumMinutes: number) {
      if (previous && !seeking) capture(previous, minimumMinutes);
      seconds = 0;
      seeking = true;
      return previous ? recent(previous.id) : empty;
    },
  };
}
