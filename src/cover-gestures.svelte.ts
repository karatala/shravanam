import { coverHoldSpeed, type CoverSide, type CoverTapActions } from "./cover-taps";
import type { PlaybackCommand, PlaybackState } from "./playback";

export type CoverGestures = ReturnType<typeof createCoverGestures>;

/** What a hold and a double tap on the cover or video do, and the short label over the place of the gesture. */
export function createCoverGestures(host: { readonly playback: PlaybackState; readonly canSeek: boolean; readonly opening: boolean; readonly russian: boolean; command: (action: PlaybackCommand) => unknown; seekBy: (seconds: number) => void }) {
  let label = $state<{ text: string; left: number; top: number } | null>(null);
  let usualSpeed: number | null = null, timer: ReturnType<typeof setTimeout> | undefined;
  const show = (text: string, area: DOMRect, share: number) => { clearTimeout(timer); label = { text, left: area.left + area.width * share, top: area.top + area.height / 2 }; };
  const actions: CoverTapActions = {
    canHold: () => !!host.playback.currentId && !host.playback.paused && !host.playback.loading && !host.opening,
    onhold(active, area) {
      if (active) {
        usualSpeed = host.playback.speed;
        const value = coverHoldSpeed(usualSpeed);
        void host.command({ type: "speed", value });
        show(`${value}×`, area, 0.5);
      } else if (usualSpeed !== null) {
        void host.command({ type: "speed", value: usualSpeed });
        usualSpeed = null; label = null;
      }
    },
    onjump(side: CoverSide, area) {
      if (!host.canSeek || host.opening) return;
      const seconds = side === "back" ? -host.playback.backward : host.playback.forward;
      host.seekBy(seconds);
      show(`${seconds < 0 ? "-" : "+"}${Math.abs(seconds)} ${host.russian ? "сек" : "sec"}`, area, side === "back" ? 0.2 : 0.8);
      timer = setTimeout(() => { label = null; }, 700);
    },
  };
  return { actions, get label() { return label; } };
}
