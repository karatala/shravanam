/**
 * Layout of the Player tab. It depends only on the logical window size after interface scaling, not on the device name.
 * - phone: one column; the page scrolls (the phone layout).
 * - stacked: a portrait tablet; the player is at the top, the markers and queue panel fills the remaining height.
 * - split: a landscape tablet or a wide window; the player at the left, the panel at the right.
 * - triple: a very wide window; the queue at the left, the player in the middle, the markers at the right.
 */
export type PlayerStageMode = "phone" | "stacked" | "split" | "triple";

export function playerStageMode(width: number, height: number): PlayerStageMode {
  if (width >= 1600) return "triple";
  // A phone on its side (also at 150 percent, where the window is only 240-360 px high) gets two columns from 600 px: one column would push the controls off the screen. A narrower one keeps one column without the cover and with one control row (see shortStageHeight).
  if (width >= 900 || (width >= 600 && width > height && height < 600)) return "split";
  if (width >= 700) return "stacked";
  return "phone";
}

/** Width of the side panel in the split and stacked layouts and of the markers column in the triple layout. */
/** Below this height a landscape window shows no cover and keeps all the player controls in one row, in one column or two. */
export const shortStageHeight = 420;

export function playerPanelWidth(mode: PlayerStageMode, width: number, height = Infinity) {
  // A phone on its side: the panel takes 42 percent, 36 percent in a short window, so the one control row fits beside it.
  if (mode === "split" && width < 720) return Math.max(200, Math.round(width * (height < shortStageHeight ? .36 : .42)));
  return mode === "triple" || width >= 1200 ? 400 : width >= 1000 ? 340 : 300;
}

/** Below this width of the player column the control row has no room for Shuffle; the button then goes to the queue panel. */
export const shuffleRowWidth = 420;
