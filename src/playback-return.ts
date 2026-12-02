type Sample = { id: string; time: number; now: number; paused: boolean; speed: number };

export function createPlaybackReturn() {
  let previous: Sample | undefined;
  let seconds = 0;
  let seeking = false;
  let beforePause: {sample: Sample; seconds: number} | undefined;
  const points = new Map<string, number>();
  function capture(sample: Sample, minimumMinutes: number) {
    const candidate = seconds >= minimumMinutes * 60 ? sample : beforePause && beforePause.seconds >= minimumMinutes * 60 ? beforePause.sample : undefined;
    beforePause = undefined;
    if (!candidate) return;
    points.delete(candidate.id);
    points.set(candidate.id, candidate.time);
    if (points.size > 100) points.delete(points.keys().next().value!);
  }
  return {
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
      return next ? points.get(next.id) : undefined;
    },
    beforeSeek(minimumMinutes: number) {
      if (previous && !seeking) capture(previous, minimumMinutes);
      seconds = 0;
      seeking = true;
      return previous ? points.get(previous.id) : undefined;
    },
  };
}
