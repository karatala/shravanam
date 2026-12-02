export type PlaybackSeek = { recordingId: string; time: number; resume: boolean };

export function clampSeek(time: number, duration: number) {
  return Math.max(0, duration > 0 ? Math.min(time, duration) : time);
}

export function createPlaybackSeek(
  preview: (target: PlaybackSeek | null) => void,
  commit: (target: PlaybackSeek, isLatest: () => boolean) => Promise<void>,
  delay = 160,
) {
  let latest: PlaybackSeek | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    latest = null;
    preview(null);
  }

  async function send() {
    if (timer !== undefined || running || !latest) return;
    const target = latest;
    running = true;
    try { await commit(target, () => latest === target); }
    finally {
      running = false;
      if (latest === target) cancel();
      else void send();
    }
  }

  return {
    cancel,
    submit(target: PlaybackSeek) {
      latest = target;
      preview(target);
      clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; void send(); }, delay);
    },
  };
}
